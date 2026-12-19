# HcpV1AuditListRequest

## Properties

| Name            | Type          | Description | Notes                      |
| --------------- | ------------- | ----------- | -------------------------- |
| **event_types** | **List[str]** |             | [optional]                 |
| **entry_id**    | **str**       |             | [optional]                 |
| **grant_id**    | **str**       |             | [optional]                 |
| **since**       | **datetime**  |             | [optional]                 |
| **until**       | **datetime**  |             | [optional]                 |
| **limit**       | **int**       |             | [optional] [default to 50] |
| **cursor**      | **str**       |             | [optional]                 |

## Example

```python
from openapi_client.models.hcp_v1_audit_list_request import HcpV1AuditListRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1AuditListRequest from a JSON string
hcp_v1_audit_list_request_instance = HcpV1AuditListRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1AuditListRequest.to_json())

# convert the object into a dict
hcp_v1_audit_list_request_dict = hcp_v1_audit_list_request_instance.to_dict()
# create an instance of HcpV1AuditListRequest from a dict
hcp_v1_audit_list_request_from_dict = HcpV1AuditListRequest.from_dict(hcp_v1_audit_list_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
