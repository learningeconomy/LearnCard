"""Check the freshly generated HCP model retains the required null-only contract."""
import json
import os
import sys
import unittest
from pathlib import Path

from pydantic import ValidationError

PACKAGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, os.environ.get('GENERATED_PYTHON_CLIENT', str(PACKAGE / 'python-client')))

from openapi_client.models.hcp_v1_entries_create200_response_any_of1_subject import (
    HcpV1EntriesCreate200ResponseAnyOf1Subject as Subject,
)


class NullOnlyRelationshipTests(unittest.TestCase):
    def test_null_is_required_and_survives_round_trip(self):
        payload = {'id': 'did:example:holder', 'relationship': None}
        for model in (Subject.model_validate(payload), Subject.from_dict(payload)):
            self.assertEqual(model.to_dict(), payload)
            self.assertEqual(json.loads(model.to_json()), payload)
        with self.assertRaises(ValidationError):
            Subject.model_validate({'id': payload['id']})
        with self.assertRaises(ValidationError):
            Subject.from_dict({'id': payload['id']})

    def test_non_null_values_are_rejected(self):
        for value in ('', 'parent', True, False, 0, 1, {}, []):
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    Subject.model_validate({'id': 'did:example:holder', 'relationship': value})
                with self.assertRaises(ValidationError):
                    Subject.from_dict({'id': 'did:example:holder', 'relationship': value})


if __name__ == '__main__':
    unittest.main(verbosity=2)
