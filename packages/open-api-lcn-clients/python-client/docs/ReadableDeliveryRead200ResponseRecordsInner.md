# ReadableDeliveryRead200ResponseRecordsInner

## Properties

| Name                | Type                                                                                                                  | Description | Notes      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **uri**             | **str**                                                                                                               |             |
| **category**        | **str**                                                                                                               |             |
| **status**          | **str**                                                                                                               |             |
| **full_credential** | **Dict[str, Optional[object]]**                                                                                       |             | [optional] |
| **credential**      | [**ReadableDeliveryRead200ResponseRecordsInnerCredential**](ReadableDeliveryRead200ResponseRecordsInnerCredential.md) |             | [optional] |

## Example

```python
from openapi_client.models.readable_delivery_read200_response_records_inner import ReadableDeliveryRead200ResponseRecordsInner

# TODO update the JSON string below
json = "{}"
# create an instance of ReadableDeliveryRead200ResponseRecordsInner from a JSON string
readable_delivery_read200_response_records_inner_instance = ReadableDeliveryRead200ResponseRecordsInner.from_json(json)
# print the JSON string representation of the object
print(ReadableDeliveryRead200ResponseRecordsInner.to_json())

# convert the object into a dict
readable_delivery_read200_response_records_inner_dict = readable_delivery_read200_response_records_inner_instance.to_dict()
# create an instance of ReadableDeliveryRead200ResponseRecordsInner from a dict
readable_delivery_read200_response_records_inner_from_dict = ReadableDeliveryRead200ResponseRecordsInner.from_dict(readable_delivery_read200_response_records_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
