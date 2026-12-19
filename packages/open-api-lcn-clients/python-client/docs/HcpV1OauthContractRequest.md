# HcpV1OauthContractRequest

## Properties

| Name       | Type    | Description | Notes |
| ---------- | ------- | ----------- | ----- |
| **ticket** | **str** |             |

## Example

```python
from openapi_client.models.hcp_v1_oauth_contract_request import HcpV1OauthContractRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1OauthContractRequest from a JSON string
hcp_v1_oauth_contract_request_instance = HcpV1OauthContractRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1OauthContractRequest.to_json())

# convert the object into a dict
hcp_v1_oauth_contract_request_dict = hcp_v1_oauth_contract_request_instance.to_dict()
# create an instance of HcpV1OauthContractRequest from a dict
hcp_v1_oauth_contract_request_from_dict = HcpV1OauthContractRequest.from_dict(hcp_v1_oauth_contract_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
