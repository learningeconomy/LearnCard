# HcpV1CredentialsStatus200Response

## Properties

| Name          | Type          | Description | Notes |
| ------------- | ------------- | ----------- | ----- |
| **withdrawn** | **List[str]** |             |
| **suspended** | **List[str]** |             |

## Example

```python
from openapi_client.models.hcp_v1_credentials_status200_response import HcpV1CredentialsStatus200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1CredentialsStatus200Response from a JSON string
hcp_v1_credentials_status200_response_instance = HcpV1CredentialsStatus200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1CredentialsStatus200Response.to_json())

# convert the object into a dict
hcp_v1_credentials_status200_response_dict = hcp_v1_credentials_status200_response_instance.to_dict()
# create an instance of HcpV1CredentialsStatus200Response from a dict
hcp_v1_credentials_status200_response_from_dict = HcpV1CredentialsStatus200Response.from_dict(hcp_v1_credentials_status200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
