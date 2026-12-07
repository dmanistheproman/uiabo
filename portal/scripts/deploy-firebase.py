"""Build and publish only the staff portal using the existing gcloud login.

Run from portal/: python scripts/deploy-firebase.py
Tokens remain in memory. This targets the separate staff site, not the main
website. Initial CORS and Firebase authorised-domain setup must already exist.
"""
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PROJECT = 'uiabo-69497'
SITE = 'uiabo-portal-69497'
API = 'https://firebasehosting.googleapis.com/v1beta1/'


def main():
    production = ROOT / '.env.production'
    if not production.is_file():
        raise ValueError('Copy .env.production.example to .env.production and fill the public Firebase values.')
    # Confirm every production field is explicit before publishing a browser build.
    values = dict(line.split('=', 1) for line in production.read_text(encoding='utf-8-sig').splitlines()
                  if '=' in line and not line.lstrip().startswith('#'))
    required = ['VITE_API_URL', 'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN',
                'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_STORAGE_BUCKET',
                'VITE_FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_APP_ID']
    if any(not values.get(k, '').strip() or values[k].startswith('replace_me') for k in required):
        raise ValueError('Production browser configuration is incomplete.')
    if values['VITE_API_URL'] != 'https://uiabo-backend-ur4e5qdefq-as.a.run.app' or values['VITE_FIREBASE_PROJECT_ID'] != PROJECT:
        raise ValueError('The production project/backend does not match this deployment target.')
    npm = shutil.which('npm.cmd') or shutil.which('npm')
    subprocess.run([npm, 'run', 'build'], cwd=ROOT, check=True)
    hosting = json.loads((ROOT/'firebase.json').read_text())['hosting']
    targets = json.loads((ROOT/'.firebaserc').read_text())['targets'][PROJECT]['hosting']
    assert hosting['target'] == 'staff-portal' and targets['staff-portal'] == [SITE]
    files, payloads = {}, {}
    for p in sorted((ROOT/'dist').rglob('*')):
        if not p.is_file():
            continue
        rel = p.relative_to(ROOT/'dist')
        if p.is_symlink() or any(x.startswith('.') for x in rel.parts) or p.suffix not in {'.html', '.css', '.js', '.svg', '.png', '.jpg', '.webp', '.ico', '.woff', '.woff2', '.ttf'}:
            raise ValueError(f'Unexpected public file: {rel}')
        data = gzip.compress(p.read_bytes(), mtime=0)
        digest = hashlib.sha256(data).hexdigest()
        files['/'+rel.as_posix()] = digest
        payloads[digest] = data
    assert '/index.html' in files
    gcloud = shutil.which('gcloud.cmd') or str(Path(os.environ['LOCALAPPDATA'])/'Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd')
    token = subprocess.check_output([gcloud, 'auth', 'print-access-token'], text=True).strip()

    def request(method, endpoint, body=None, binary=False):
        url = endpoint if endpoint.startswith('https://') else API+endpoint
        if urllib.parse.urlparse(url).hostname not in {'firebasehosting.googleapis.com', 'upload-firebasehosting.googleapis.com'}:
            raise ValueError('Unexpected deployment host')
        data = body if binary else json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers={
            'Authorization': 'Bearer '+token, 'x-goog-user-project': PROJECT,
            'Content-Type': 'application/octet-stream' if binary else 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                result = r.read()
                return json.loads(result) if result and not binary else {}
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f'Hosting HTTP {exc.code}: {exc.read().decode()}') from None

    # Refuse to publish if the separate site is not in the intended project.
    site = request('GET', f'projects/{PROJECT}/sites/{SITE}')
    assert site['name'] == f'projects/{PROJECT}/sites/{SITE}'
    config = {
        'headers': [{'glob': r['source'], 'headers': {h['key']: h['value'] for h in r['headers']}}
                    for r in hosting['headers']],
        'rewrites': [{'glob': r['source'], 'path': r['destination']} for r in hosting['rewrites']]}
    version = request('POST', f'sites/{SITE}/versions', {'config': config})['name']
    print('Created portal version:', version, flush=True)
    upload = request('POST', version+':populateFiles', {'files': files})
    for digest in upload.get('uploadRequiredHashes', []):
        request('POST', upload['uploadUrl']+'/'+digest, payloads[digest], binary=True)
    final = request('PATCH', version+'?update_mask=status', {'status': 'FINALIZED'})
    assert final['status'] == 'FINALIZED'
    release = request('POST', f'sites/{SITE}/releases?versionName='+urllib.parse.quote(version, safe=''), {})
    print(json.dumps({'release': release['name'], 'version': version, 'files': len(files),
                      'url': f'https://{SITE}.web.app'}, indent=2))


if __name__ == '__main__':
    main()
