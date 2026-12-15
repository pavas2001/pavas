#!/usr/bin/env python3
"""Builds shine-quotation.html: the whole quotation maker in ONE html file
(styles, program, fonts and images inlined), so it can be emailed, copied
to a pen drive or hosted anywhere.

    python3 build-single.py            -> shine-quotation.html
    python3 build-single.py --body X   -> also writes X without <html>/<head> (for claude.ai hosting)
"""
import base64, json, mimetypes, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
MIME = {'.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png'}

def data_uri(rel):
    path = os.path.join(HERE, rel)
    ext = os.path.splitext(path)[1].lower()
    mime = MIME.get(ext) or mimetypes.guess_type(path)[0]
    with open(path, 'rb') as f:
        return f'data:{mime};base64,' + base64.b64encode(f.read()).decode()

def read(name):
    with open(os.path.join(HERE, name), encoding='utf-8') as f:
        return f.read()

css = re.sub(r'url\((assets/[^)]+)\)', lambda m: f'url({data_uri(m.group(1))})', read('styles.css'))
js = read('app.js')
# files the program refers to by name
refs = sorted(set(re.findall(r"assets/[\w./-]+\.(?:jpg|png)", js)))
assets = {r: data_uri(r) for r in refs}
html = read('index.html')
logo = data_uri("assets/logo-badge.png")
html = html.replace('href="assets/logo-badge.png"', f'href="{logo}"').replace('src="assets/logo-badge.png"', f'src="{logo}"')

head_extra = (f'<style>\n{css}\n</style>')
scripts = (f'<script>window.__ASSETS = {json.dumps(assets)};</script>\n'
           f'<script>\n{js.replace("</script", "<\\/script")}\n</script>')

# bundled libraries (PDF maker): inline them so the file works offline
html = re.sub(r'<script src="(assets/lib/[^"]+)"></script>',
              lambda m: '<script>\n' + re.sub(r'//# sourceMappingURL=\S+', '', read(m.group(1))).replace('</script', '<\\/script') + '\n</script>', html)
full = html.replace('<link rel="stylesheet" href="styles.css">', head_extra).replace('<script src="app.js"></script>', scripts)
assert 'styles.css' not in full and 'app.js"' not in full
out = os.path.join(HERE, 'shine-quotation.html')
with open(out, 'w', encoding='utf-8') as f:
    f.write(full)
print('wrote', out, f'{os.path.getsize(out) / 1e6:.2f} MB')

if '--body' in sys.argv:
    body_out = sys.argv[sys.argv.index('--body') + 1]
    title = re.search(r'<title>.*?</title>', full).group(0)
    body = re.search(r'<body>(.*)</body>', full, re.S).group(1)
    icon = re.search(r'<link rel="icon"[^>]*>', full).group(0)
    with open(body_out, 'w', encoding='utf-8') as f:
        f.write(f'{title}\n{icon}\n{head_extra}\n{body}')
    print('wrote', body_out)
