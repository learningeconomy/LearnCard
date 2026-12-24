# HcpV1EntriesCreate200ResponseAnyOf1Content

## Properties

| Name         | Type                                                                                  | Description | Notes      |
| ------------ | ------------------------------------------------------------------------------------- | ----------- | ---------- |
| **profile**  | **str**                                                                               |             |
| **value**    | [**HcpV1EntriesCreateRequestContentValue**](HcpV1EntriesCreateRequestContentValue.md) |             |
| **language** | **str**                                                                               |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of1_content import HcpV1EntriesCreate200ResponseAnyOf1Content

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Content from a JSON string
hcp_v1_entries_create200_response_any_of1_content_instance = HcpV1EntriesCreate200ResponseAnyOf1Content.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOf1Content.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of1_content_dict = hcp_v1_entries_create200_response_any_of1_content_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Content from a dict
hcp_v1_entries_create200_response_any_of1_content_from_dict = HcpV1EntriesCreate200ResponseAnyOf1Content.from_dict(hcp_v1_entries_create200_response_any_of1_content_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
