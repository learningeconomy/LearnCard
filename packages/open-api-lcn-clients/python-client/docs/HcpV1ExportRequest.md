# HcpV1ExportRequest

## Properties

| Name                 | Type     | Description | Notes                         |
| -------------------- | -------- | ----------- | ----------------------------- |
| **exclude_deleted**  | **bool** |             | [optional] [default to False] |
| **include_versions** | **bool** |             | [optional] [default to False] |

## Example

```python
from openapi_client.models.hcp_v1_export_request import HcpV1ExportRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1ExportRequest from a JSON string
hcp_v1_export_request_instance = HcpV1ExportRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1ExportRequest.to_json())

# convert the object into a dict
hcp_v1_export_request_dict = hcp_v1_export_request_instance.to_dict()
# create an instance of HcpV1ExportRequest from a dict
hcp_v1_export_request_from_dict = HcpV1ExportRequest.from_dict(hcp_v1_export_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
