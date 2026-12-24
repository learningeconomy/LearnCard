# HcpV1CredentialsDismissRequest

## Properties

| Name           | Type    | Description | Notes |
| -------------- | ------- | ----------- | ----- |
| **source_key** | **str** |             |
| **uri**        | **str** |             |

## Example

```python
from openapi_client.models.hcp_v1_credentials_dismiss_request import HcpV1CredentialsDismissRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1CredentialsDismissRequest from a JSON string
hcp_v1_credentials_dismiss_request_instance = HcpV1CredentialsDismissRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1CredentialsDismissRequest.to_json())

# convert the object into a dict
hcp_v1_credentials_dismiss_request_dict = hcp_v1_credentials_dismiss_request_instance.to_dict()
# create an instance of HcpV1CredentialsDismissRequest from a dict
hcp_v1_credentials_dismiss_request_from_dict = HcpV1CredentialsDismissRequest.from_dict(hcp_v1_credentials_dismiss_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
