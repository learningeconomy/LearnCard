# HcpV1AuditList200ResponseEventsInnerParticipants

## Properties

| Name                      | Type                                                                                                                          | Description | Notes      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **initiator**             | [**HcpV1AuditList200ResponseEventsInnerParticipantsInitiator**](HcpV1AuditList200ResponseEventsInnerParticipantsInitiator.md) |             |
| **authorizing_principal** | [**HcpV1GrantsList200ResponseInnerSubject**](HcpV1GrantsList200ResponseInnerSubject.md)                                       |             |
| **provider**              | [**HcpV1GrantsList200ResponseInnerSubject**](HcpV1GrantsList200ResponseInnerSubject.md)                                       |             |
| **retrieval_id**          | **str**                                                                                                                       |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_audit_list200_response_events_inner_participants import HcpV1AuditList200ResponseEventsInnerParticipants

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1AuditList200ResponseEventsInnerParticipants from a JSON string
hcp_v1_audit_list200_response_events_inner_participants_instance = HcpV1AuditList200ResponseEventsInnerParticipants.from_json(json)
# print the JSON string representation of the object
print(HcpV1AuditList200ResponseEventsInnerParticipants.to_json())

# convert the object into a dict
hcp_v1_audit_list200_response_events_inner_participants_dict = hcp_v1_audit_list200_response_events_inner_participants_instance.to_dict()
# create an instance of HcpV1AuditList200ResponseEventsInnerParticipants from a dict
hcp_v1_audit_list200_response_events_inner_participants_from_dict = HcpV1AuditList200ResponseEventsInnerParticipants.from_dict(hcp_v1_audit_list200_response_events_inner_participants_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
