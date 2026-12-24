# ContractsGetConsentedData200ResponseRecordsInnerCredentials

## Properties

| Name           | Type                                                                                                                                                              | Description | Notes      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **categories** | **Dict[str, List[str]]**                                                                                                                                          |             |
| **selected**   | [**List[ContractsGetConsentedData200ResponseRecordsInnerCredentialsSelectedInner]**](ContractsGetConsentedData200ResponseRecordsInnerCredentialsSelectedInner.md) |             | [optional] |

## Example

```python
from openapi_client.models.contracts_get_consented_data200_response_records_inner_credentials import ContractsGetConsentedData200ResponseRecordsInnerCredentials

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsGetConsentedData200ResponseRecordsInnerCredentials from a JSON string
contracts_get_consented_data200_response_records_inner_credentials_instance = ContractsGetConsentedData200ResponseRecordsInnerCredentials.from_json(json)
# print the JSON string representation of the object
print(ContractsGetConsentedData200ResponseRecordsInnerCredentials.to_json())

# convert the object into a dict
contracts_get_consented_data200_response_records_inner_credentials_dict = contracts_get_consented_data200_response_records_inner_credentials_instance.to_dict()
# create an instance of ContractsGetConsentedData200ResponseRecordsInnerCredentials from a dict
contracts_get_consented_data200_response_records_inner_credentials_from_dict = ContractsGetConsentedData200ResponseRecordsInnerCredentials.from_dict(contracts_get_consented_data200_response_records_inner_credentials_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
