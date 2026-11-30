"""Run-scoped HTTP fallback for Paperclip collectors; reads existing agent credentials only.

python import_tasks.py list
python import_tasks.py upsert --payload /path/to/tasks.json
python import_tasks.py report --payload /path/to/source-status.json
python import_tasks.py dispatch
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote, urlencode


def post_json(url, value, headers):
    request = urllib.request.Request(
        url,
        data=json.dumps(value, ensure_ascii=False).encode('utf-8'),
        headers={**headers, 'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def dispatch(base, board_url, company, headers):
    if 'X-Paperclip-Run-Id' not in headers:
        raise ValueError('The handoff requires a Paperclip run ID.')
    issue_url = base + '/api/companies/' + quote(company, safe='') + '/issues'
    run_id = headers['X-Paperclip-Run-Id']
    run = None
    result = {'dispatched': 0, 'errors': 0}
    for _ in range(5):
        prepared = post_json(
            board_url, {'op': 'prepare_handoff', 'companyId': company}, headers
        )
        if prepared.get('blocked'):
            result['errors'] += 1
            continue
        task = prepared.get('task')
        if not task:
            break
        finish = {'op': 'finish_handoff', 'companyId': company, 'doc_id': task['doc_id']}
        try:
            if run is None:
                request = urllib.request.Request(
                    base + '/api/heartbeat-runs/' + quote(run_id, safe=''), headers=headers
                )
                with urllib.request.urlopen(request, timeout=30) as response:
                    run = json.load(response)
            if (run.get('id') != run_id or run.get('companyId') != company
                    or run.get('responsibleUserId') != task['ownerUserId']):
                finish['error'] = 'owner_mismatch'
                post_json(board_url, finish, headers)
                result['errors'] += 1
                break
            issue = post_json(issue_url, task['issue'], headers)
            stages = (issue.get('executionPolicy') or {}).get('stages') or []
            reviewer = task['issue']['executionPolicy']['stages'][0]['participants'][0]
            review_set = any(
                stage.get('type') == 'review' and any(
                    entry.get('agentId') == reviewer['agentId']
                    for entry in stage.get('participants', [])
                )
                for stage in stages
            )
            if issue.get('status') == 'backlog':
                finish['error'] = 'existing_backlog'
            elif (issue.get('id') and issue.get('identifier')
                  and issue.get('visibility') == 'private'
                  and issue.get('responsibleUserId') == task['ownerUserId']
                  and review_set):
                finish['issue'] = {'id': issue['id'], 'identifier': issue['identifier']}
            else:
                finish['error'] = 'creation_failed'
        except (OSError, ValueError, AttributeError):
            finish['error'] = 'creation_failed'
        linked = post_json(board_url, finish, headers)
        result['dispatched' if linked else 'errors'] += 1
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['list', 'upsert', 'report', 'dispatch'])
    parser.add_argument('--payload', type=Path)
    args = parser.parse_args()
    base = os.environ.get('PAPERCLIP_API_URL', '').rstrip('/')
    company = os.environ.get('PAPERCLIP_COMPANY_ID', '')
    key = os.environ.get('PAPERCLIP_API_KEY', '')
    if not base or not company or not key:
        parser.error('PAPERCLIP_API_URL, PAPERCLIP_COMPANY_ID und PAPERCLIP_API_KEY müssen im Agentenlauf vorhanden sein. Keine Schlüssel als Argument übergeben.')
    url = base + '/api/plugins/srahmel.personal-todo/api/board'
    headers = {'Authorization': 'Bearer ' + key}
    run_id = os.environ.get('PAPERCLIP_RUN_ID')
    if run_id:
        headers['X-Paperclip-Run-Id'] = run_id
    if args.command == 'dispatch':
        try:
            result = dispatch(base, url, company, headers)
        except (OSError, ValueError, AttributeError):
            print('Die automatische Übergabe konnte nicht abgeschlossen werden.', file=sys.stderr)
            return 1
        print(json.dumps(result))
        return int(result['errors'] > 0)
    body = None
    if args.command == 'list':
        url += '?' + urlencode({'companyId': company})
    else:
        if not args.payload:
            parser.error('--payload fehlt.')
        value = json.loads(args.payload.read_text(encoding='utf-8'))
        if not isinstance(value, dict):
            parser.error('Payload muss ein JSON-Objekt sein.')
        value.update(companyId=company, op='ingest' if args.command == 'upsert' else 'report')
        body = json.dumps(value, ensure_ascii=False).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    request = urllib.request.Request(url, data=body, headers=headers, method='GET' if body is None else 'POST')
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            result = json.load(response)
    except urllib.error.HTTPError as error:
        # Show the plugin's bounded validation message, never request headers or raw bodies.
        message = 'Paperclip hat den Zugriff abgelehnt oder konnte die Aktion nicht speichern.'
        try:
            detail = json.loads(error.read(8192)).get('error')
            if isinstance(detail, str) and len(detail) <= 1000:
                message = detail
        except (ValueError, AttributeError):
            pass
        print(json.dumps({'error': message, 'status': error.code}, ensure_ascii=False), file=sys.stderr)
        return 1
    except urllib.error.URLError:
        print('Paperclip ist aus diesem Agentenlauf nicht erreichbar.', file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
