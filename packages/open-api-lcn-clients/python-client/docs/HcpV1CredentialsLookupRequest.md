# HcpV1CredentialsLookupRequest

## Properties

| Name            | Type          | Description | Notes |
| --------------- | ------------- | ----------- | ----- |
| **source_keys** | **List[str]** |             |

## Example

```python
from openapi_client.models.hcp_v1_credentials_lookup_request import HcpV1CredentialsLookupRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1CredentialsLookupRequest from a JSON string
hcp_v1_credentials_lookup_request_instance = HcpV1CredentialsLookupRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1CredentialsLookupRequest.to_json())

# convert the object into a dict
hcp_v1_credentials_lookup_request_dict = hcp_v1_credentials_lookup_request_instance.to_dict()
# create an instance of HcpV1CredentialsLookupRequest from a dict
hcp_v1_credentials_lookup_request_from_dict = HcpV1CredentialsLookupRequest.from_dict(hcp_v1_credentials_lookup_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
