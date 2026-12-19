# HcpV1EntriesCreate200ResponseAnyOf1Classification

## Properties

| Name                   | Type          | Description | Notes      |
| ---------------------- | ------------- | ----------- | ---------- |
| **categories**         | **List[str]** |             |
| **dimension**          | **str**       |             |
| **permitted_purposes** | **List[str]** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of1_classification import HcpV1EntriesCreate200ResponseAnyOf1Classification

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Classification from a JSON string
hcp_v1_entries_create200_response_any_of1_classification_instance = HcpV1EntriesCreate200ResponseAnyOf1Classification.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOf1Classification.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of1_classification_dict = hcp_v1_entries_create200_response_any_of1_classification_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Classification from a dict
hcp_v1_entries_create200_response_any_of1_classification_from_dict = HcpV1EntriesCreate200ResponseAnyOf1Classification.from_dict(hcp_v1_entries_create200_response_any_of1_classification_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
