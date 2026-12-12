# ContractsGetConsentFlowContract200Response

## Properties

| Name                             | Type                                                                                                                                                                                          | Description | Notes      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **readable_delivery_recipients** | [**List[ContractsGetConsentFlowContract200ResponseReadableDeliveryRecipientsInner]**](ContractsGetConsentFlowContract200ResponseReadableDeliveryRecipientsInner.md)                           |             | [optional] |
| **referral_program**             | **str**                                                                                                                                                                                       |             | [optional] |
| **contract**                     | [**StorageResolve200ResponseAnyOfAnyOf1**](StorageResolve200ResponseAnyOfAnyOf1.md)                                                                                                           |             |
| **owner**                        | [**BoostGetBoostRecipients200ResponseInnerToAnyOf3**](BoostGetBoostRecipients200ResponseInnerToAnyOf3.md)                                                                                     |             |
| **name**                         | **str**                                                                                                                                                                                       |             |
| **subtitle**                     | **str**                                                                                                                                                                                       |             | [optional] |
| **description**                  | **str**                                                                                                                                                                                       |             | [optional] |
| **reason_for_accessing**         | **str**                                                                                                                                                                                       |             | [optional] |
| **image**                        | **str**                                                                                                                                                                                       |             | [optional] |
| **uri**                          | **str**                                                                                                                                                                                       |             |
| **needs_guardian_consent**       | **bool**                                                                                                                                                                                      |             | [optional] |
| **redirect_url**                 | **str**                                                                                                                                                                                       |             | [optional] |
| **front_door_boost_uri**         | **str**                                                                                                                                                                                       |             | [optional] |
| **created_at**                   | **str**                                                                                                                                                                                       |             |
| **updated_at**                   | **str**                                                                                                                                                                                       |             |
| **expires_at**                   | **str**                                                                                                                                                                                       |             | [optional] |
| **auto_boosts**                  | **List[str]**                                                                                                                                                                                 |             | [optional] |
| **writers**                      | [**List[BoostGetBoostRecipients200ResponseInnerToAnyOf3]**](BoostGetBoostRecipients200ResponseInnerToAnyOf3.md)                                                                               |             | [optional] |
| **recipients**                   | [**List[CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractRecipientsInner]**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerContractRecipientsInner.md) |             | [optional] |
| **audience_version**             | **int**                                                                                                                                                                                       |             | [optional] |
| **version**                      | **int**                                                                                                                                                                                       |             |
| **status**                       | **str**                                                                                                                                                                                       |             | [optional] |
| **latest_update**                | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerCumulativeUpdate**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerCumulativeUpdate.md)                     |             | [optional] |

## Example

```python
from openapi_client.models.contracts_get_consent_flow_contract200_response import ContractsGetConsentFlowContract200Response

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsGetConsentFlowContract200Response from a JSON string
contracts_get_consent_flow_contract200_response_instance = ContractsGetConsentFlowContract200Response.from_json(json)
# print the JSON string representation of the object
print(ContractsGetConsentFlowContract200Response.to_json())

# convert the object into a dict
contracts_get_consent_flow_contract200_response_dict = contracts_get_consent_flow_contract200_response_instance.to_dict()
# create an instance of ContractsGetConsentFlowContract200Response from a dict
contracts_get_consent_flow_contract200_response_from_dict = ContractsGetConsentFlowContract200Response.from_dict(contracts_get_consent_flow_contract200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
