# HcpV1EntriesCreate200ResponseAnyOf1Record

## Properties

| Name           | Type                                                                                                              | Description | Notes |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **status**     | **str**                                                                                                           |             |
| **version**    | **int**                                                                                                           |             |
| **provenance** | [**HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance**](HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance.md) |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of1_record import HcpV1EntriesCreate200ResponseAnyOf1Record

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Record from a JSON string
hcp_v1_entries_create200_response_any_of1_record_instance = HcpV1EntriesCreate200ResponseAnyOf1Record.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOf1Record.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of1_record_dict = hcp_v1_entries_create200_response_any_of1_record_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Record from a dict
hcp_v1_entries_create200_response_any_of1_record_from_dict = HcpV1EntriesCreate200ResponseAnyOf1Record.from_dict(hcp_v1_entries_create200_response_any_of1_record_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
