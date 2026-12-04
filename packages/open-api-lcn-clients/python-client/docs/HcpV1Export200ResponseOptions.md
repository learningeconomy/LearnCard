# HcpV1Export200ResponseOptions

## Properties

| Name                 | Type     | Description | Notes |
| -------------------- | -------- | ----------- | ----- |
| **exclude_deleted**  | **bool** |             |
| **include_versions** | **bool** |             |
| **include_audit**    | **bool** |             |

## Example

```python
from openapi_client.models.hcp_v1_export200_response_options import HcpV1Export200ResponseOptions

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1Export200ResponseOptions from a JSON string
hcp_v1_export200_response_options_instance = HcpV1Export200ResponseOptions.from_json(json)
# print the JSON string representation of the object
print(HcpV1Export200ResponseOptions.to_json())

# convert the object into a dict
hcp_v1_export200_response_options_dict = hcp_v1_export200_response_options_instance.to_dict()
# create an instance of HcpV1Export200ResponseOptions from a dict
hcp_v1_export200_response_options_from_dict = HcpV1Export200ResponseOptions.from_dict(hcp_v1_export200_response_options_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
