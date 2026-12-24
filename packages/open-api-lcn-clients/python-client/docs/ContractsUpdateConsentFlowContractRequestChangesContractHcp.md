# ContractsUpdateConsentFlowContractRequestChangesContractHcp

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
from openapi_client.models.contracts_update_consent_flow_contract_request_changes_contract_hcp import ContractsUpdateConsentFlowContractRequestChangesContractHcp

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsUpdateConsentFlowContractRequestChangesContractHcp from a JSON string
contracts_update_consent_flow_contract_request_changes_contract_hcp_instance = ContractsUpdateConsentFlowContractRequestChangesContractHcp.from_json(json)
# print the JSON string representation of the object
print(ContractsUpdateConsentFlowContractRequestChangesContractHcp.to_json())

# convert the object into a dict
contracts_update_consent_flow_contract_request_changes_contract_hcp_dict = contracts_update_consent_flow_contract_request_changes_contract_hcp_instance.to_dict()
# create an instance of ContractsUpdateConsentFlowContractRequestChangesContractHcp from a dict
contracts_update_consent_flow_contract_request_changes_contract_hcp_from_dict = ContractsUpdateConsentFlowContractRequestChangesContractHcp.from_dict(contracts_update_consent_flow_contract_request_changes_contract_hcp_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
