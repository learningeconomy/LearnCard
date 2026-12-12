# HcpV1OauthDenyRequest

## Properties

| Name       | Type    | Description | Notes |
| ---------- | ------- | ----------- | ----- |
| **ticket** | **str** |             |

## Example

```python
from openapi_client.models.hcp_v1_oauth_deny_request import HcpV1OauthDenyRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1OauthDenyRequest from a JSON string
hcp_v1_oauth_deny_request_instance = HcpV1OauthDenyRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1OauthDenyRequest.to_json())

# convert the object into a dict
hcp_v1_oauth_deny_request_dict = hcp_v1_oauth_deny_request_instance.to_dict()
# create an instance of HcpV1OauthDenyRequest from a dict
hcp_v1_oauth_deny_request_from_dict = HcpV1OauthDenyRequest.from_dict(hcp_v1_oauth_deny_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
