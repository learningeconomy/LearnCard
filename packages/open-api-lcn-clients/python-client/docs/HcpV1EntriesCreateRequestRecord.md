# HcpV1EntriesCreateRequestRecord

## Properties

| Name           | Type                                                                                          | Description | Notes |
| -------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **provenance** | [**HcpV1EntriesCreateRequestRecordProvenance**](HcpV1EntriesCreateRequestRecordProvenance.md) |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_create_request_record import HcpV1EntriesCreateRequestRecord

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreateRequestRecord from a JSON string
hcp_v1_entries_create_request_record_instance = HcpV1EntriesCreateRequestRecord.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreateRequestRecord.to_json())

# convert the object into a dict
hcp_v1_entries_create_request_record_dict = hcp_v1_entries_create_request_record_instance.to_dict()
# create an instance of HcpV1EntriesCreateRequestRecord from a dict
hcp_v1_entries_create_request_record_from_dict = HcpV1EntriesCreateRequestRecord.from_dict(hcp_v1_entries_create_request_record_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
