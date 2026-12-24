# CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTerms

## Properties

| Name               | Type                                                                                                                                                                                                            | Description | Notes      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **external_grant** | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsExternalGrant**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsExternalGrant.md) |             | [optional] |
| **outcomes**       | **List[str]**                                                                                                                                                                                                   |             | [optional] |
| **read**           | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsRead**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsRead.md)                   |             |
| **write**          | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTermsWrite**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTermsWrite.md)                                                   |             |
| **denied_writers** | **List[str]**                                                                                                                                                                                                   |             | [optional] |
| **hcp**            | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsHcp**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsHcp.md)                     |             | [optional] |

## Example

```python
from openapi_client.models.credential_get_holder_export_metadata200_response_consent_records_inner_transactions_inner_terms import CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTerms

# TODO update the JSON string below
json = "{}"
# create an instance of CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTerms from a JSON string
credential_get_holder_export_metadata200_response_consent_records_inner_transactions_inner_terms_instance = CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTerms.from_json(json)
# print the JSON string representation of the object
print(CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTerms.to_json())

# convert the object into a dict
credential_get_holder_export_metadata200_response_consent_records_inner_transactions_inner_terms_dict = credential_get_holder_export_metadata200_response_consent_records_inner_transactions_inner_terms_instance.to_dict()
# create an instance of CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTerms from a dict
credential_get_holder_export_metadata200_response_consent_records_inner_transactions_inner_terms_from_dict = CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTerms.from_dict(credential_get_holder_export_metadata200_response_consent_records_inner_transactions_inner_terms_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
