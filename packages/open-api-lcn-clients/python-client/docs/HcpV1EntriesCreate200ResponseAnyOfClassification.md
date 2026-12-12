# HcpV1EntriesCreate200ResponseAnyOfClassification

## Properties

| Name                   | Type          | Description | Notes      |
| ---------------------- | ------------- | ----------- | ---------- |
| **categories**         | **List[str]** |             |
| **dimension**          | **str**       |             |
| **permitted_purposes** | **List[str]** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of_classification import HcpV1EntriesCreate200ResponseAnyOfClassification

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOfClassification from a JSON string
hcp_v1_entries_create200_response_any_of_classification_instance = HcpV1EntriesCreate200ResponseAnyOfClassification.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOfClassification.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of_classification_dict = hcp_v1_entries_create200_response_any_of_classification_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOfClassification from a dict
hcp_v1_entries_create200_response_any_of_classification_from_dict = HcpV1EntriesCreate200ResponseAnyOfClassification.from_dict(hcp_v1_entries_create200_response_any_of_classification_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
