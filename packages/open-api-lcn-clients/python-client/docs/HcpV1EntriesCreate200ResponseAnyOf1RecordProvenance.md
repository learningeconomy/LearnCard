# HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance

## Properties

| Name                     | Type                                                                                                                                                | Description | Notes |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **asserted_by**          | [**HcpV1EntriesCreate200ResponseAnyOf1RecordProvenanceAssertedBy**](HcpV1EntriesCreate200ResponseAnyOf1RecordProvenanceAssertedBy.md)               |             |
| **asserted_at**          | **str**                                                                                                                                             |             |
| **source**               | **str**                                                                                                                                             |             |
| **submitted_by_client**  | [**HcpV1EntriesCreate200ResponseAnyOf1RecordProvenanceSubmittedByClient**](HcpV1EntriesCreate200ResponseAnyOf1RecordProvenanceSubmittedByClient.md) |             |
| **authorized_under**     | **str**                                                                                                                                             |             |
| **recorded_by_provider** | **str**                                                                                                                                             |             |
| **recorded_at**          | **str**                                                                                                                                             |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of1_record_provenance import HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance from a JSON string
hcp_v1_entries_create200_response_any_of1_record_provenance_instance = HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of1_record_provenance_dict = hcp_v1_entries_create200_response_any_of1_record_provenance_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance from a dict
hcp_v1_entries_create200_response_any_of1_record_provenance_from_dict = HcpV1EntriesCreate200ResponseAnyOf1RecordProvenance.from_dict(hcp_v1_entries_create200_response_any_of1_record_provenance_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
