# HcpV1Meta200Response

## Properties

| Name                      | Type                                                                                                      | Description | Notes |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **hcp_version**           | **str**                                                                                                   |             |
| **api_version**           | **str**                                                                                                   |             |
| **spec**                  | [**HcpV1Meta200ResponseSpec**](HcpV1Meta200ResponseSpec.md)                                               |             |
| **operations**            | **List[str]**                                                                                             |             |
| **supported_categories**  | [**List[HcpV1Meta200ResponseSupportedCategoriesInner]**](HcpV1Meta200ResponseSupportedCategoriesInner.md) |             |
| **category_registry**     | **str**                                                                                                   |             |
| **custom_categories**     | [**HcpV1Meta200ResponseCustomCategories**](HcpV1Meta200ResponseCustomCategories.md)                       |             |
| **accepts_entry_schemas** | **List[str]**                                                                                             |             |
| **content_profiles**      | **List[str]**                                                                                             |             |
| **minimization_method**   | **str**                                                                                                   |             |
| **audit_durability**      | [**HcpV1Meta200ResponseAuditDurability**](HcpV1Meta200ResponseAuditDurability.md)                         |             |
| **audit_integrity**       | **str**                                                                                                   |             |
| **storage_encryption**    | **str**                                                                                                   |             |
| **pagination**            | [**HcpV1Meta200ResponsePagination**](HcpV1Meta200ResponsePagination.md)                                   |             |

## Example

```python
from openapi_client.models.hcp_v1_meta200_response import HcpV1Meta200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1Meta200Response from a JSON string
hcp_v1_meta200_response_instance = HcpV1Meta200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1Meta200Response.to_json())

# convert the object into a dict
hcp_v1_meta200_response_dict = hcp_v1_meta200_response_instance.to_dict()
# create an instance of HcpV1Meta200Response from a dict
hcp_v1_meta200_response_from_dict = HcpV1Meta200Response.from_dict(hcp_v1_meta200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
