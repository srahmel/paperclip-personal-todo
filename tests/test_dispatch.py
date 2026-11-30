import io
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from import_tasks import dispatch


class DispatchTest(unittest.TestCase):
    def setUp(self):
        self.base = 'http://127.0.0.1:3100'
        self.board = self.base + '/plugin'
        self.headers = {'X-Paperclip-Run-Id': 'run'}
        self.review = {
            'stages': [{'type': 'review', 'participants': [{'agentId': 'reviewer'}]}],
        }
        self.prepared = {
            'task': {
                'doc_id': 'entry',
                'ownerUserId': 'owner',
                'issue': {'status': 'todo', 'visibility': 'private', 'executionPolicy': self.review},
            }
        }

    def run_response(self, owner):
        return io.BytesIO(json.dumps({
            'id': 'run', 'companyId': 'company', 'responsibleUserId': owner,
        }).encode())

    def test_different_owner_blocks_before_issue_creation(self):
        with patch('import_tasks.post_json', side_effect=[self.prepared, None]) as post:
            with patch('import_tasks.urllib.request.urlopen', return_value=self.run_response('other')):
                result = dispatch(self.base, self.board, 'company', self.headers)
        self.assertEqual(result, {'dispatched': 0, 'errors': 1})
        self.assertTrue(all(call.args[0] == self.board for call in post.call_args_list))
        self.assertEqual(post.call_args.args[1]['error'], 'owner_mismatch')

    def test_private_issue_and_review_are_verified_before_linking(self):
        created = {
            'id': 'issue', 'identifier': 'DEMO-1', 'status': 'todo',
            'visibility': 'private', 'responsibleUserId': 'owner',
            'executionPolicy': self.review,
        }
        for policy_present in [True, False]:
            with self.subTest(policy_present=policy_present):
                issue = {**created, 'executionPolicy': self.review if policy_present else None}
                responses = [self.prepared, issue, {'id': 'issue'} if policy_present else None, {'task': None}]
                with patch('import_tasks.post_json', side_effect=responses) as post:
                    with patch('import_tasks.urllib.request.urlopen', return_value=self.run_response('owner')):
                        result = dispatch(self.base, self.board, 'company', self.headers)
                self.assertEqual(result['dispatched'], int(policy_present))
                self.assertEqual(result['errors'], int(not policy_present))
                finish = post.call_args_list[2].args[1]
                self.assertEqual('issue' in finish, policy_present)
