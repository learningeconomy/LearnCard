# HcpV1EntriesCreateRequestRecordProvenance

## Properties

| Name            | Type                                                                        | Description | Notes      |
| --------------- | --------------------------------------------------------------------------- | ----------- | ---------- |
| **asserted_by** | [**HcpV1EntriesCreateRequestSubject**](HcpV1EntriesCreateRequestSubject.md) |             | [optional] |
| **asserted_at** | **datetime**                                                                |             | [optional] |
| **source**      | **str**                                                                     |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_create_request_record_provenance import HcpV1EntriesCreateRequestRecordProvenance

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreateRequestRecordProvenance from a JSON string
hcp_v1_entries_create_request_record_provenance_instance = HcpV1EntriesCreateRequestRecordProvenance.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreateRequestRecordProvenance.to_json())

# convert the object into a dict
hcp_v1_entries_create_request_record_provenance_dict = hcp_v1_entries_create_request_record_provenance_instance.to_dict()
# create an instance of HcpV1EntriesCreateRequestRecordProvenance from a dict
hcp_v1_entries_create_request_record_provenance_from_dict = HcpV1EntriesCreateRequestRecordProvenance.from_dict(hcp_v1_entries_create_request_record_provenance_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
