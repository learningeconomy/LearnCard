# HcpV1CredentialsAddRequest

## Properties

| Name                  | Type                            | Description | Notes      |
| --------------------- | ------------------------------- | ----------- | ---------- |
| **uri**               | **str**                         |             |
| **credential**        | **Dict[str, Optional[object]]** |             |
| **confirm_sensitive** | **bool**                        |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_credentials_add_request import HcpV1CredentialsAddRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1CredentialsAddRequest from a JSON string
hcp_v1_credentials_add_request_instance = HcpV1CredentialsAddRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1CredentialsAddRequest.to_json())

# convert the object into a dict
hcp_v1_credentials_add_request_dict = hcp_v1_credentials_add_request_instance.to_dict()
# create an instance of HcpV1CredentialsAddRequest from a dict
hcp_v1_credentials_add_request_from_dict = HcpV1CredentialsAddRequest.from_dict(hcp_v1_credentials_add_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
