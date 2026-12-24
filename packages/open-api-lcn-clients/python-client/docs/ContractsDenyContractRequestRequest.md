# ContractsDenyContractRequestRequest

## Properties

| Name             | Type    | Description | Notes      |
| ---------------- | ------- | ----------- | ---------- |
| **contract_uri** | **str** |             |
| **request_id**   | **str** |             | [optional] |

## Example

```python
from openapi_client.models.contracts_deny_contract_request_request import ContractsDenyContractRequestRequest

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsDenyContractRequestRequest from a JSON string
contracts_deny_contract_request_request_instance = ContractsDenyContractRequestRequest.from_json(json)
# print the JSON string representation of the object
print(ContractsDenyContractRequestRequest.to_json())

# convert the object into a dict
contracts_deny_contract_request_request_dict = contracts_deny_contract_request_request_instance.to_dict()
# create an instance of ContractsDenyContractRequestRequest from a dict
contracts_deny_contract_request_request_from_dict = ContractsDenyContractRequestRequest.from_dict(contracts_deny_contract_request_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
