# HcpV1OauthApproveRequest

## Properties

| Name                | Type     | Description | Notes      |
| ------------------- | -------- | ----------- | ---------- |
| **ticket**          | **str**  |             |
| **duration**        | **str**  |             | [optional] |
| **confirm_ongoing** | **bool** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_oauth_approve_request import HcpV1OauthApproveRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1OauthApproveRequest from a JSON string
hcp_v1_oauth_approve_request_instance = HcpV1OauthApproveRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1OauthApproveRequest.to_json())

# convert the object into a dict
hcp_v1_oauth_approve_request_dict = hcp_v1_oauth_approve_request_instance.to_dict()
# create an instance of HcpV1OauthApproveRequest from a dict
hcp_v1_oauth_approve_request_from_dict = HcpV1OauthApproveRequest.from_dict(hcp_v1_oauth_approve_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
