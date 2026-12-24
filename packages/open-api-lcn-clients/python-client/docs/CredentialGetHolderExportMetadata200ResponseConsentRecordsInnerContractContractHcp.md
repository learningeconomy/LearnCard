# CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp

## Properties

| Name                 | Type                                                                                                                                                                                                            | Description | Notes      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **agents**           | **List[str]**                                                                                                                                                                                                   |             |
| **categories**       | **List[str]**                                                                                                                                                                                                   |             |
| **actions**          | **List[str]**                                                                                                                                                                                                   |             |
| **category_actions** | **Dict[str, List[str]]**                                                                                                                                                                                        |             | [optional] |
| **purposes**         | [**List[CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcpPurposesInner]**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcpPurposesInner.md) |             |
| **duration**         | **str**                                                                                                                                                                                                         |             |

## Example

```python
from openapi_client.models.credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_hcp import CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp

# TODO update the JSON string below
json = "{}"
# create an instance of CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp from a JSON string
credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_hcp_instance = CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp.from_json(json)
# print the JSON string representation of the object
print(CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp.to_json())

# convert the object into a dict
credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_hcp_dict = credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_hcp_instance.to_dict()
# create an instance of CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp from a dict
credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_hcp_from_dict = CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractContractHcp.from_dict(credential_get_holder_export_metadata200_response_consent_records_inner_contract_contract_hcp_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
