# HcpV1Meta200ResponseSpec

## Properties

| Name           | Type    | Description | Notes |
| -------------- | ------- | ----------- | ----- |
| **repository** | **str** |             |
| **path**       | **str** |             |
| **commit**     | **str** |             |

## Example

```python
from openapi_client.models.hcp_v1_meta200_response_spec import HcpV1Meta200ResponseSpec

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1Meta200ResponseSpec from a JSON string
hcp_v1_meta200_response_spec_instance = HcpV1Meta200ResponseSpec.from_json(json)
# print the JSON string representation of the object
print(HcpV1Meta200ResponseSpec.to_json())

# convert the object into a dict
hcp_v1_meta200_response_spec_dict = hcp_v1_meta200_response_spec_instance.to_dict()
# create an instance of HcpV1Meta200ResponseSpec from a dict
hcp_v1_meta200_response_spec_from_dict = HcpV1Meta200ResponseSpec.from_dict(hcp_v1_meta200_response_spec_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
