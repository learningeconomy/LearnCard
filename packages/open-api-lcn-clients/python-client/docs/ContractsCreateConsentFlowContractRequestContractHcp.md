# ContractsCreateConsentFlowContractRequestContractHcp

## Properties

| Name                 | Type                                                                                                                                                | Description | Notes      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **agents**           | **List[str]**                                                                                                                                       |             |
| **categories**       | **List[str]**                                                                                                                                       |             |
| **actions**          | **List[str]**                                                                                                                                       |             |
| **category_actions** | **Dict[str, List[str]]**                                                                                                                            |             | [optional] |
| **purposes**         | [**List[ContractsCreateConsentFlowContractRequestContractHcpPurposesInner]**](ContractsCreateConsentFlowContractRequestContractHcpPurposesInner.md) |             |
| **duration**         | **str**                                                                                                                                             |             |

## Example

```python
from openapi_client.models.contracts_create_consent_flow_contract_request_contract_hcp import ContractsCreateConsentFlowContractRequestContractHcp

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsCreateConsentFlowContractRequestContractHcp from a JSON string
contracts_create_consent_flow_contract_request_contract_hcp_instance = ContractsCreateConsentFlowContractRequestContractHcp.from_json(json)
# print the JSON string representation of the object
print(ContractsCreateConsentFlowContractRequestContractHcp.to_json())

# convert the object into a dict
contracts_create_consent_flow_contract_request_contract_hcp_dict = contracts_create_consent_flow_contract_request_contract_hcp_instance.to_dict()
# create an instance of ContractsCreateConsentFlowContractRequestContractHcp from a dict
contracts_create_consent_flow_contract_request_contract_hcp_from_dict = ContractsCreateConsentFlowContractRequestContractHcp.from_dict(contracts_create_consent_flow_contract_request_contract_hcp_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
