# CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContract

## Properties

| Name                 | Type                                                                                                                                                                                | Description | Notes      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **expected_issuers** | **List[str]**                                                                                                                                                                       |             | [optional] |
| **read**             | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractRead**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractRead.md)   |             |
| **write**            | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractWrite**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractWrite.md) |             |
| **hcp**              | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp.md)     |             | [optional] |

## Example

```python
from openapi_client.models.credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract import CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContract

# TODO update the JSON string below
json = "{}"
# create an instance of CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContract from a JSON string
credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_instance = CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContract.from_json(json)
# print the JSON string representation of the object
print(CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContract.to_json())

# convert the object into a dict
credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_dict = credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_instance.to_dict()
# create an instance of CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContract from a dict
credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_from_dict = CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContract.from_dict(credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
