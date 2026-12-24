# ContractsUpdateReferralOutcomeRequest

## Properties

| Name                 | Type     | Description | Notes                         |
| -------------------- | -------- | ----------- | ----------------------------- |
| **terms_uri**        | **str**  |             |
| **uri**              | **str**  |             |
| **audience_version** | **int**  |             | [optional]                    |
| **remove**           | **bool** |             | [optional] [default to False] |

## Example

```python
from openapi_client.models.contracts_update_referral_outcome_request import ContractsUpdateReferralOutcomeRequest

# TODO update the JSON string below
json = "{}"
# create an instance of ContractsUpdateReferralOutcomeRequest from a JSON string
contracts_update_referral_outcome_request_instance = ContractsUpdateReferralOutcomeRequest.from_json(json)
# print the JSON string representation of the object
print(ContractsUpdateReferralOutcomeRequest.to_json())

# convert the object into a dict
contracts_update_referral_outcome_request_dict = contracts_update_referral_outcome_request_instance.to_dict()
# create an instance of ContractsUpdateReferralOutcomeRequest from a dict
contracts_update_referral_outcome_request_from_dict = ContractsUpdateReferralOutcomeRequest.from_dict(contracts_update_referral_outcome_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
