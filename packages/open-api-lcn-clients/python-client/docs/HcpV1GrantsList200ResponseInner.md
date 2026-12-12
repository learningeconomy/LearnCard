# HcpV1GrantsList200ResponseInner

## Properties

| Name                      | Type                                                                                                                                                                      | Description | Notes |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **grant_id**              | **str**                                                                                                                                                                   |             |
| **subject**               | [**HcpV1GrantsList200ResponseInnerSubject**](HcpV1GrantsList200ResponseInnerSubject.md)                                                                                   |             |
| **authorizing_principal** | [**HcpV1GrantsList200ResponseInnerSubject**](HcpV1GrantsList200ResponseInnerSubject.md)                                                                                   |             |
| **client**                | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceSubmittedByClient**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceSubmittedByClient.md) |             |
| **access**                | [**List[HcpV1GrantsList200ResponseInnerAccessInner]**](HcpV1GrantsList200ResponseInnerAccessInner.md)                                                                     |             |
| **scopes**                | **List[str]**                                                                                                                                                             |             |
| **grant_type**            | **str**                                                                                                                                                                   |             |
| **issued_at**             | **str**                                                                                                                                                                   |             |
| **expires_at**            | **str**                                                                                                                                                                   |             |
| **status**                | **str**                                                                                                                                                                   |             |
| **source**                | [**HcpV1GrantsList200ResponseInnerSource**](HcpV1GrantsList200ResponseInnerSource.md)                                                                                     |             |
| **can_write**             | **bool**                                                                                                                                                                  |             |

## Example

```python
from openapi_client.models.hcp_v1_grants_list200_response_inner import HcpV1GrantsList200ResponseInner

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsList200ResponseInner from a JSON string
hcp_v1_grants_list200_response_inner_instance = HcpV1GrantsList200ResponseInner.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsList200ResponseInner.to_json())

# convert the object into a dict
hcp_v1_grants_list200_response_inner_dict = hcp_v1_grants_list200_response_inner_instance.to_dict()
# create an instance of HcpV1GrantsList200ResponseInner from a dict
hcp_v1_grants_list200_response_inner_from_dict = HcpV1GrantsList200ResponseInner.from_dict(hcp_v1_grants_list200_response_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
