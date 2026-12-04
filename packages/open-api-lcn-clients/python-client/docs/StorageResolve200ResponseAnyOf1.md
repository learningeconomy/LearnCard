# StorageResolve200ResponseAnyOf1

## Properties

| Name               | Type                                                                                                                                                                                                            | Description | Notes      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **external_grant** | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsExternalGrant**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsExternalGrant.md) |             | [optional] |
| **outcomes**       | **List[str]**                                                                                                                                                                                                   |             | [optional] |
| **read**           | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsRead**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsRead.md)                   |             |
| **write**          | [**StorageResolve200ResponseAnyOf1Write**](StorageResolve200ResponseAnyOf1Write.md)                                                                                                                             |             |
| **denied_writers** | **List[str]**                                                                                                                                                                                                   |             | [optional] |
| **hcp**            | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsHcp**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsHcp.md)                     |             | [optional] |

## Example

```python
from openapi_client.models.storage_resolve200_response_any_of1 import StorageResolve200ResponseAnyOf1

# TODO update the JSON string below
json = "{}"
# create an instance of StorageResolve200ResponseAnyOf1 from a JSON string
storage_resolve200_response_any_of1_instance = StorageResolve200ResponseAnyOf1.from_json(json)
# print the JSON string representation of the object
print(StorageResolve200ResponseAnyOf1.to_json())

# convert the object into a dict
storage_resolve200_response_any_of1_dict = storage_resolve200_response_any_of1_instance.to_dict()
# create an instance of StorageResolve200ResponseAnyOf1 from a dict
storage_resolve200_response_any_of1_from_dict = StorageResolve200ResponseAnyOf1.from_dict(storage_resolve200_response_any_of1_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
