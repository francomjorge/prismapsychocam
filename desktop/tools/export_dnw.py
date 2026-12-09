"""Export the exact pinned DNW operation list to ONNX. No retraining or substitute model."""
import argparse, hashlib, json, struct
from pathlib import Path
import numpy as np
import onnx
from onnx import helper as h, numpy_helper as nh, TensorProto as T
import onnxruntime as ort

HASHES={
 "pandas":"1fcb04f133a74c132c094598d7e58bc5c8df88ddb57b9494ebf9c65b842d606d",
 "eyeballs":"2b4d4057f6a279428e4a64fdb679db86a6e2f2867e7d7e1f65bb46c9d07b88f8",
 "four":"8289db46506b8f92fe4f54238ec07838d8fd2de016e2728b79ad8c007a15fccd"
}
def read(path):
    b=path.read_bytes(); assert b[:4]==b'DNW1'
    assert hashlib.sha256(b).hexdigest()==HASHES[path.stem], 'unexpected model'
    n=struct.unpack_from('<I',b,4)[0]; header=json.loads(b[8:8+n])
    values=np.frombuffer(b,dtype='<f4',offset=8+n)
    g=header['gpuTexels']*4
    assert len(values)==g+header['cpuFloats'] and np.isfinite(values).all()
    return header,values[:g],values[g:]
def unpack(op,gpu):
    k,ic,oc=op['kernel'],op['inChannels'],op['outChannels']
    pi,po=(ic+3)//4*4,(oc+3)//4*4
    a=op['weightOffset']*4
    weights=gpu[a:a+k*k*pi*po].reshape(k,k,pi,po)[:,:,:ic,:oc].transpose(3,2,0,1).copy()
    b=op['biasOffset']*4
    return weights,gpu[b:b+oc].copy()
def export(path,target):
    header,gpu,cpu=read(path)
    nodes=[];initializers=[];counter=0
    def const(v):
        nonlocal counter
        counter+=1;name=f'v{counter}';initializers.append(nh.from_array(np.asarray(v),name));return name
    def node(op,inputs,output=None,**attrs):
        nonlocal counter
        if output is None:counter+=1;output=f'n{counter}'
        nodes.append(h.make_node(op,inputs,[output],name=output,**attrs));return output
    def ct(key):
        spec=header['cpuTensors'][key]
        return cpu[spec['offset']:spec['offset']+spec['length']].reshape(spec['shape']).copy()
    condition=header['conditioning']
    controls=condition['controls'] if condition else []
    inputs=[h.make_tensor_value_info(header['inputName'],T.FLOAT,[1,3,'height','width'])]
    hidden=None
    if condition:
        inputs.append(h.make_tensor_value_info('controls',T.FLOAT,[1,condition['dims']]))
        hidden=node('Relu',[node('Add',[node('MatMul',['controls',const(ct('film.w1'))]),const(ct('film.b1'))])])
    for op in header['ops']:
        src,out=op['in'],op['out']
        if op['type']=='conv':
            weights,bias=unpack(op,gpu);k=op['kernel'];r=k//2
            # Browser uses CLAMP_TO_EDGE, not zero or reflection.
            if r:src=node('Pad',[src,const(np.array([0,0,r,r,0,0,r,r],np.int64))],mode='edge')
            value=node('Conv',[src,const(weights),const(bias)],strides=[op['stride']]*2)
            if op['activation']=='relu':value=node('Relu',[value])
            if op['activation']=='tanh01':value=node('Add',[node('Mul',[node('Tanh',[value]),const(np.float32(.5))]),const(np.float32(.5))])
        elif op['type']=='norm':
            slot=op['slot'];ch=op['channels'];aff=[]
            for suffix in ['gamma','beta']:
                v=const(ct(f'norm{slot}.{suffix}'))
                key=f'film.{suffix}W{slot}'
                if hidden and key in header['cpuTensors']:
                    v=node('Reshape',[node('Add',[node('MatMul',[hidden,const(ct(key))]),v]),const(np.array([ch],np.int64))])
                aff.append(v)
            value=node('InstanceNormalization',[src,*aff],epsilon=1e-5)
            if op['skip']:value=node('Add',[value,op['skip']])
            if op['relu']:value=node('Relu',[value])
        elif op['type']=='resize':
            value=node('Resize',[src,'',const(np.array([1,1,op['scale'],op['scale']],np.float32))],mode='nearest',coordinate_transformation_mode='asymmetric',nearest_mode='floor')
        else:raise ValueError(op['type'])
        node('Identity',[value],out)
    graph=h.make_graph(nodes,'DreamNet-'+path.stem,inputs,[h.make_tensor_value_info(header['outputName'],T.FLOAT,[1,3,'out_height','out_width'])],initializers)
    model=h.make_model(graph,opset_imports=[h.make_opsetid('',13)],producer_name='PRISMA-DNW-export',ir_version=8)
    onnx.checker.check_model(model);onnx.save(model,target/(path.stem+'.onnx'))
    # Independent NumPy evaluator of the DNW, including non-default controls.
    rng=np.random.default_rng(12345);x=rng.random((1,3,24,32),dtype=np.float32)
    vector=np.array([[c['min']+.37*(c['max']-c['min']) for c in controls]],np.float32)
    v={header['inputName']:x};z=np.maximum(vector@ct('film.w1')+ct('film.b1'),0) if condition else None
    for op in header['ops']:
        a=v[op['in']]
        if op['type']=='conv':
            w,b=unpack(op,gpu);r=op['kernel']//2;s=op['stride']
            a=np.pad(a,((0,0),(0,0),(r,r),(r,r)),mode='edge')
            view=np.lib.stride_tricks.sliding_window_view(a,(op['kernel'],op['kernel']),axis=(2,3))[:,:,::s,::s]
            q=np.einsum('nchwkl,ockl->nohw',view,w,optimize=True)+b[None,:,None,None]
            if op['activation']=='relu':q=np.maximum(q,0)
            if op['activation']=='tanh01':q=np.tanh(q)*.5+.5
        elif op['type']=='norm':
            slot=op['slot'];aff=[]
            for suffix in ['gamma','beta']:
                b=ct(f'norm{slot}.{suffix}');key=f'film.{suffix}W{slot}'
                if z is not None and key in header['cpuTensors']:b=b+(z@ct(key)).reshape(-1)
                aff.append(b[None,:,None,None])
            mean=a.mean(axis=(2,3),keepdims=True)
            var=np.maximum((a*a).mean(axis=(2,3),keepdims=True)-mean*mean,0)
            q=(a-mean)/np.sqrt(var+1e-5)*aff[0]+aff[1]
            if op['skip']:q=q+v[op['skip']]
            if op['relu']:q=np.maximum(q,0)
        else:q=np.repeat(np.repeat(a,op['scale'],axis=2),op['scale'],axis=3)
        v[op['out']]=q
    opts=ort.SessionOptions();opts.intra_op_num_threads=2
    session=ort.InferenceSession(str(target/(path.stem+'.onnx')),sess_options=opts,providers=['CPUExecutionProvider'])
    feed={header['inputName']:x}
    if condition:feed['controls']=vector
    actual=session.run(None,feed)[0];expected=v[header['outputName']]
    err=np.abs(actual-expected);mx=float(err.max());rms=float(np.sqrt(np.mean(err**2)))
    assert np.isfinite(actual).all() and mx<.01 and rms<.002,(path,mx,rms)
    meta={'name':header['name'],'input':header['inputName'],'output':header['outputName'],'controls':controls,'dnw_sha256':HASHES[path.stem],'validation':{'max':mx,'rms':rms}}
    (target/(path.stem+'.json')).write_text(json.dumps(meta,indent=2),encoding='utf8')
    print('DNW_ONNX_PASS',path.stem,mx,rms)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('source',type=Path);p.add_argument('out',type=Path);args=p.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    for name in HASHES:export(args.source/(name+'.dnw'),args.out)
