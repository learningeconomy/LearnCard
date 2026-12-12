# HcpV1EntriesCreateRequestClassification

## Properties

| Name           | Type          | Description | Notes      |
| -------------- | ------------- | ----------- | ---------- |
| **categories** | **List[str]** |             |
| **dimension**  | **str**       |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create_request_classification import HcpV1EntriesCreateRequestClassification

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreateRequestClassification from a JSON string
hcp_v1_entries_create_request_classification_instance = HcpV1EntriesCreateRequestClassification.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreateRequestClassification.to_json())

# convert the object into a dict
hcp_v1_entries_create_request_classification_dict = hcp_v1_entries_create_request_classification_instance.to_dict()
# create an instance of HcpV1EntriesCreateRequestClassification from a dict
hcp_v1_entries_create_request_classification_from_dict = HcpV1EntriesCreateRequestClassification.from_dict(hcp_v1_entries_create_request_classification_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
