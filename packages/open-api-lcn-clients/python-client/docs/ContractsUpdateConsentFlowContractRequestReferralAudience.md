# ContractsUpdateConsentFlowContractRequestReferralAudience

## Properties

| Name                    | Type          | Description | Notes                         |
| ----------------------- | ------------- | ----------- | ----------------------------- |
| **recipients**          | **List[str]** |             |
| **expected_recipients** | **List[str]** |             |
| **allow_reconsent**     | **bool**      |             | [optional] [default to False] |

## Example

```python
from openapi_client.models.contracts_update_consent_flow_contract_request_referral_audience import ContractsUpdateConsentFlowContractRequestReferralAudience

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsUpdateConsentFlowContractRequestReferralAudience from a JSON string
contracts_update_consent_flow_contract_request_referral_audience_instance = ContractsUpdateConsentFlowContractRequestReferralAudience.from_json(json)
# print the JSON string representation of the object
print(ContractsUpdateConsentFlowContractRequestReferralAudience.to_json())

# convert the object into a dict
contracts_update_consent_flow_contract_request_referral_audience_dict = contracts_update_consent_flow_contract_request_referral_audience_instance.to_dict()
# create an instance of ContractsUpdateConsentFlowContractRequestReferralAudience from a dict
contracts_update_consent_flow_contract_request_referral_audience_from_dict = ContractsUpdateConsentFlowContractRequestReferralAudience.from_dict(contracts_update_consent_flow_contract_request_referral_audience_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
