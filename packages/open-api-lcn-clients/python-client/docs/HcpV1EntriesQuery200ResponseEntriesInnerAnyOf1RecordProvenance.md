# HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance

## Properties

| Name                     | Type                                                                                                                                                                      | Description | Notes |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **asserted_by**          | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceAssertedBy**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceAssertedBy.md)               |             |
| **asserted_at**          | **str**                                                                                                                                                                   |             |
| **source**               | **str**                                                                                                                                                                   |             |
| **submitted_by_client**  | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceSubmittedByClient**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceSubmittedByClient.md) |             |
| **authorized_under**     | **str**                                                                                                                                                                   |             |
| **recorded_by_provider** | **str**                                                                                                                                                                   |             |
| **recorded_at**          | **str**                                                                                                                                                                   |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_query200_response_entries_inner_any_of1_record_provenance import HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance from a JSON string
hcp_v1_entries_query200_response_entries_inner_any_of1_record_provenance_instance = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance.to_json())

# convert the object into a dict
hcp_v1_entries_query200_response_entries_inner_any_of1_record_provenance_dict = hcp_v1_entries_query200_response_entries_inner_any_of1_record_provenance_instance.to_dict()
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance from a dict
hcp_v1_entries_query200_response_entries_inner_any_of1_record_provenance_from_dict = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenance.from_dict(hcp_v1_entries_query200_response_entries_inner_any_of1_record_provenance_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
