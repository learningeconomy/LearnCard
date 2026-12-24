# HcpV1GrantsCreateRequestSource

## Properties

| Name                 | Type    | Description | Notes      |
| -------------------- | ------- | ----------- | ---------- |
| **type**             | **str** |             |
| **contract_uri**     | **str** |             |
| **contract_version** | **int** |             |
| **terms_uri**        | **str** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_grants_create_request_source import HcpV1GrantsCreateRequestSource

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsCreateRequestSource from a JSON string
hcp_v1_grants_create_request_source_instance = HcpV1GrantsCreateRequestSource.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsCreateRequestSource.to_json())

# convert the object into a dict
hcp_v1_grants_create_request_source_dict = hcp_v1_grants_create_request_source_instance.to_dict()
# create an instance of HcpV1GrantsCreateRequestSource from a dict
hcp_v1_grants_create_request_source_from_dict = HcpV1GrantsCreateRequestSource.from_dict(hcp_v1_grants_create_request_source_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
