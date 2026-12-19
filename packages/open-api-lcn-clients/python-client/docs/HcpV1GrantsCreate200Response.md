# HcpV1GrantsCreate200Response

## Properties

| Name                      | Type                                                                                                                                                                      | Description | Notes |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **grant_id**              | **str**                                                                                                                                                                   |             |
| **subject**               | [**HcpV1GrantsList200ResponseInnerSubject**](HcpV1GrantsList200ResponseInnerSubject.md)                                                                                   |             |
| **authorizing_principal** | [**HcpV1GrantsList200ResponseInnerSubject**](HcpV1GrantsList200ResponseInnerSubject.md)                                                                                   |             |
| **client**                | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceSubmittedByClient**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1RecordProvenanceSubmittedByClient.md) |             |
| **access**                | [**List[HcpV1GrantsCreate200ResponseAccessInner]**](HcpV1GrantsCreate200ResponseAccessInner.md)                                                                           |             |
| **scopes**                | **List[str]**                                                                                                                                                             |             |
| **grant_type**            | **str**                                                                                                                                                                   |             |
| **issued_at**             | **str**                                                                                                                                                                   |             |
| **expires_at**            | **str**                                                                                                                                                                   |             |
| **status**                | **str**                                                                                                                                                                   |             |
| **source**                | [**HcpV1GrantsCreate200ResponseSource**](HcpV1GrantsCreate200ResponseSource.md)                                                                                           |             |
| **can_write**             | **bool**                                                                                                                                                                  |             |

## Example

```python
from openapi_client.models.hcp_v1_grants_create200_response import HcpV1GrantsCreate200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsCreate200Response from a JSON string
hcp_v1_grants_create200_response_instance = HcpV1GrantsCreate200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsCreate200Response.to_json())

# convert the object into a dict
hcp_v1_grants_create200_response_dict = hcp_v1_grants_create200_response_instance.to_dict()
# create an instance of HcpV1GrantsCreate200Response from a dict
hcp_v1_grants_create200_response_from_dict = HcpV1GrantsCreate200Response.from_dict(hcp_v1_grants_create200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
