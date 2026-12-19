# HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record

## Properties

| Name           | Type                                                                                                                                    | Description | Notes |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **status**     | **str**                                                                                                                                 |             |
| **version**    | **int**                                                                                                                                 |             |
| **provenance** | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance.md) |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_query200_response_entries_inner_any_of1_record import HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record from a JSON string
hcp_v1_entries_query200_response_entries_inner_any_of1_record_instance = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record.to_json())

# convert the object into a dict
hcp_v1_entries_query200_response_entries_inner_any_of1_record_dict = hcp_v1_entries_query200_response_entries_inner_any_of1_record_instance.to_dict()
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record from a dict
hcp_v1_entries_query200_response_entries_inner_any_of1_record_from_dict = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record.from_dict(hcp_v1_entries_query200_response_entries_inner_any_of1_record_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
