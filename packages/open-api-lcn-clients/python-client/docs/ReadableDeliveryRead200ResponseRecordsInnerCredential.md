# ReadableDeliveryRead200ResponseRecordsInnerCredential

## Properties

| Name                | Type                                                                                                                                          | Description | Notes      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **name**            | **str**                                                                                                                                       |             | [optional] |
| **type**            | **List[str]**                                                                                                                                 |             |
| **issuer**          | **str**                                                                                                                                       |             |
| **issuance_date**   | **str**                                                                                                                                       |             | [optional] |
| **expiration_date** | **str**                                                                                                                                       |             | [optional] |
| **valid_from**      | **str**                                                                                                                                       |             | [optional] |
| **valid_until**     | **str**                                                                                                                                       |             | [optional] |
| **boost_uri**       | **str**                                                                                                                                       |             | [optional] |
| **verification**    | [**ReadableDeliveryRead200ResponseRecordsInnerCredentialVerification**](ReadableDeliveryRead200ResponseRecordsInnerCredentialVerification.md) |             |

## Example

```python
from openapi_client.models.readable_delivery_read200_response_records_inner_credential import ReadableDeliveryRead200ResponseRecordsInnerCredential

# TODO update the JSON string below
json = "{}"
# create an instance of ReadableDeliveryRead200ResponseRecordsInnerCredential from a JSON string
readable_delivery_read200_response_records_inner_credential_instance = ReadableDeliveryRead200ResponseRecordsInnerCredential.from_json(json)
# print the JSON string representation of the object
print(ReadableDeliveryRead200ResponseRecordsInnerCredential.to_json())

# convert the object into a dict
readable_delivery_read200_response_records_inner_credential_dict = readable_delivery_read200_response_records_inner_credential_instance.to_dict()
# create an instance of ReadableDeliveryRead200ResponseRecordsInnerCredential from a dict
readable_delivery_read200_response_records_inner_credential_from_dict = ReadableDeliveryRead200ResponseRecordsInnerCredential.from_dict(readable_delivery_read200_response_records_inner_credential_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
