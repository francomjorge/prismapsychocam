"""Embed only runtime browser modules, not datasets, in the firmware."""
import pathlib, sys
root=pathlib.Path(sys.argv[1])
out=pathlib.Path(sys.argv[2])
paths=[*sorted((root/'lab').glob('*.html')),*sorted((root/'lab').glob('*.css')),*sorted((root/'lab').glob('*.mjs')),*sorted((root/'core').glob('*.mjs')),*sorted((root/'engines').rglob('*.mjs')),*sorted((root/'sources').rglob('*.mjs'))]
parts=[]; rows=[]
for i,p in enumerate(paths):
    rel=p.relative_to(root).as_posix()
    uri='/lab/'+('' if rel=='lab/index.html' else rel.removeprefix('lab/') if rel.startswith('lab/') else rel)
    # UI modules live at /lab/ui/ to retain ../core, ../engines and ../sources imports.
    if rel.startswith('lab/'):
        uri='/lab/ui/'+rel.removeprefix('lab/')
        if rel=='lab/index.html': uri='/lab/ui/classic.html'
    data=p.read_bytes()
    mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'application/javascript; charset=utf-8'}[p.suffix]
    parts.append('static const unsigned char asset_%d[]={%s};'%(i,','.join(map(str,data))))
    rows.append('{"%s","%s",asset_%d,sizeof(asset_%d)},'%(uri,mime,i,i))
out.write_text('\n'.join(parts)+'\nstatic const lab_asset_t lab_assets[]={\n'+'\n'.join(rows)+'\n};\n')
