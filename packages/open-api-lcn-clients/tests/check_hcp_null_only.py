"""Check the freshly generated HCP model retains the required null-only contract."""
import json
import os
import sys
import unittest
from pathlib import Path
from typing import Optional, get_args

from pydantic import BaseModel, ValidationError

PACKAGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, os.environ.get('GENERATED_PYTHON_CLIENT', str(PACKAGE / 'python-client')))

from openapi_client.models.hcp_v1_entries_create200_response import (
    HcpV1EntriesCreate200Response as CreateResponse,
)


def find_subject_model(response_model):
    """Follow the response's generated union instead of assuming a branch number."""
    subjects = []
    for name, field in response_model.model_fields.items():
        if not (name.startswith('anyof_schema_') and name.endswith('_validator')):
            continue
        for branch in get_args(field.annotation) or (field.annotation,):
            fields = getattr(branch, 'model_fields', {})
            if 'subject' in fields:
                subjects.append(fields['subject'].annotation)
    if len(subjects) != 1:
        raise AssertionError(
            f'Expected one HCP create response union branch with a subject, found {len(subjects)}'
        )
    subject = subjects[0]
    if 'relationship' not in getattr(subject, 'model_fields', {}):
        raise AssertionError('HCP create response subject is missing the relationship field')
    return subject


class SubjectDiscoveryTests(unittest.TestCase):
    def test_branch_order_does_not_affect_subject_discovery(self):
        class Subject(BaseModel):
            id: str
            relationship: None

        class Entry(BaseModel):
            subject: Subject

        class Other(BaseModel):
            status: str

        class EntryFirst(BaseModel):
            anyof_schema_1_validator: Optional[Entry] = None
            anyof_schema_2_validator: Optional[Other] = None

        class EntryLast(BaseModel):
            anyof_schema_1_validator: Optional[Other] = None
            anyof_schema_2_validator: Optional[Entry] = None

        self.assertIs(find_subject_model(EntryFirst), Subject)
        self.assertIs(find_subject_model(EntryLast), Subject)

        class NoEntry(BaseModel):
            anyof_schema_1_validator: Optional[Other] = None

        class MultipleEntries(BaseModel):
            anyof_schema_1_validator: Optional[Entry] = None
            anyof_schema_2_validator: Optional[Entry] = None

        with self.assertRaisesRegex(AssertionError, 'found 0'):
            find_subject_model(NoEntry)
        with self.assertRaisesRegex(AssertionError, 'found 2'):
            find_subject_model(MultipleEntries)

    def test_missing_relationship_has_a_clear_failure(self):
        class Subject(BaseModel):
            id: str

        class Entry(BaseModel):
            subject: Subject

        class Response(BaseModel):
            anyof_schema_1_validator: Optional[Entry] = None

        with self.assertRaisesRegex(AssertionError, 'missing the relationship field'):
            find_subject_model(Response)


class NullOnlyRelationshipTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.subject_model = find_subject_model(CreateResponse)

    def test_null_is_required_and_survives_round_trip(self):
        payload = {'id': 'did:example:holder', 'relationship': None}
        for model in (self.subject_model.model_validate(payload), self.subject_model.from_dict(payload)):
            self.assertEqual(model.to_dict(), payload)
            self.assertEqual(json.loads(model.to_json()), payload)
        with self.assertRaises(ValidationError):
            self.subject_model.model_validate({'id': payload['id']})
        with self.assertRaises(ValidationError):
            self.subject_model.from_dict({'id': payload['id']})

    def test_non_null_values_are_rejected(self):
        for value in ('', 'parent', True, False, 0, 1, {}, []):
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    self.subject_model.model_validate({'id': 'did:example:holder', 'relationship': value})
                with self.assertRaises(ValidationError):
                    self.subject_model.from_dict({'id': 'did:example:holder', 'relationship': value})


if __name__ == '__main__':
    unittest.main(verbosity=2)
