# HcpV1CredentialsForgetRequest

## Properties

| Name     | Type          | Description | Notes |
| -------- | ------------- | ----------- | ----- |
| **uris** | **List[str]** |             |

## Example

```python
from openapi_client.models.hcp_v1_credentials_forget_request import HcpV1CredentialsForgetRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1CredentialsForgetRequest from a JSON string
hcp_v1_credentials_forget_request_instance = HcpV1CredentialsForgetRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1CredentialsForgetRequest.to_json())

# convert the object into a dict
hcp_v1_credentials_forget_request_dict = hcp_v1_credentials_forget_request_instance.to_dict()
# create an instance of HcpV1CredentialsForgetRequest from a dict
hcp_v1_credentials_forget_request_from_dict = HcpV1CredentialsForgetRequest.from_dict(hcp_v1_credentials_forget_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
