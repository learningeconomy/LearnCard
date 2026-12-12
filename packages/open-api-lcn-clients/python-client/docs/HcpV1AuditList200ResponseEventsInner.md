# HcpV1AuditList200ResponseEventsInner

## Properties

| Name                    | Type                                                                                                                  | Description | Notes      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **event_id**            | **str**                                                                                                               |             |
| **event_type**          | **str**                                                                                                               |             |
| **timestamp**           | **str**                                                                                                               |             |
| **participants**        | [**HcpV1AuditList200ResponseEventsInnerParticipants**](HcpV1AuditList200ResponseEventsInnerParticipants.md)           |             |
| **entry_id**            | **str**                                                                                                               |             |
| **categories**          | **List[str]**                                                                                                         |             |
| **purpose**             | **str**                                                                                                               |             |
| **purpose_description** | **str**                                                                                                               |             |
| **grant_id**            | **str**                                                                                                               |             |
| **disclosed**           | [**List[HcpV1AuditList200ResponseEventsInnerDisclosedInner]**](HcpV1AuditList200ResponseEventsInnerDisclosedInner.md) |             | [optional] |
| **data**                | **Dict[str, Optional[object]]**                                                                                       |             |

## Example

```python
from openapi_client.models.hcp_v1_audit_list200_response_events_inner import HcpV1AuditList200ResponseEventsInner

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1AuditList200ResponseEventsInner from a JSON string
hcp_v1_audit_list200_response_events_inner_instance = HcpV1AuditList200ResponseEventsInner.from_json(json)
# print the JSON string representation of the object
print(HcpV1AuditList200ResponseEventsInner.to_json())

# convert the object into a dict
hcp_v1_audit_list200_response_events_inner_dict = hcp_v1_audit_list200_response_events_inner_instance.to_dict()
# create an instance of HcpV1AuditList200ResponseEventsInner from a dict
hcp_v1_audit_list200_response_events_inner_from_dict = HcpV1AuditList200ResponseEventsInner.from_dict(hcp_v1_audit_list200_response_events_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
