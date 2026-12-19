# HcpV1Meta200ResponseSupportedCategoriesInner

## Properties

| Name            | Type    | Description | Notes      |
| --------------- | ------- | ----------- | ---------- |
| **id**          | **str** |             |
| **name**        | **str** |             |
| **description** | **str** |             |
| **sensitivity** | **str** |             |
| **registry**    | **str** |             | [optional] |
| **definer**     | **str** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_meta200_response_supported_categories_inner import HcpV1Meta200ResponseSupportedCategoriesInner

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1Meta200ResponseSupportedCategoriesInner from a JSON string
hcp_v1_meta200_response_supported_categories_inner_instance = HcpV1Meta200ResponseSupportedCategoriesInner.from_json(json)
# print the JSON string representation of the object
print(HcpV1Meta200ResponseSupportedCategoriesInner.to_json())

# convert the object into a dict
hcp_v1_meta200_response_supported_categories_inner_dict = hcp_v1_meta200_response_supported_categories_inner_instance.to_dict()
# create an instance of HcpV1Meta200ResponseSupportedCategoriesInner from a dict
hcp_v1_meta200_response_supported_categories_inner_from_dict = HcpV1Meta200ResponseSupportedCategoriesInner.from_dict(hcp_v1_meta200_response_supported_categories_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
