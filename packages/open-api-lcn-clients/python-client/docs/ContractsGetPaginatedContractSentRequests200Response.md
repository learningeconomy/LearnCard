# ContractsGetPaginatedContractSentRequests200Response

## Properties

| Name         | Type                                                                                                              | Description | Notes      |
| ------------ | ----------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **cursor**   | **str**                                                                                                           |             | [optional] |
| **has_more** | **bool**                                                                                                          |             |
| **records**  | [**List[ContractsGetContractSentRequests200ResponseInner]**](ContractsGetContractSentRequests200ResponseInner.md) |             |

## Example

```python
from openapi_client.models.contracts_get_paginated_contract_sent_requests200_response import ContractsGetPaginatedContractSentRequests200Response

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsGetPaginatedContractSentRequests200Response from a JSON string
contracts_get_paginated_contract_sent_requests200_response_instance = ContractsGetPaginatedContractSentRequests200Response.from_json(json)
# print the JSON string representation of the object
print(ContractsGetPaginatedContractSentRequests200Response.to_json())

# convert the object into a dict
contracts_get_paginated_contract_sent_requests200_response_dict = contracts_get_paginated_contract_sent_requests200_response_instance.to_dict()
# create an instance of ContractsGetPaginatedContractSentRequests200Response from a dict
contracts_get_paginated_contract_sent_requests200_response_from_dict = ContractsGetPaginatedContractSentRequests200Response.from_dict(contracts_get_paginated_contract_sent_requests200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
