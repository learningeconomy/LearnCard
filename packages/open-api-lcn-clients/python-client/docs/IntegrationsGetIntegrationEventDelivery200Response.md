# IntegrationsGetIntegrationEventDelivery200Response

## Properties

| Name             | Type    | Description | Notes      |
| ---------------- | ------- | ----------- | ---------- |
| **delivery_key** | **str** |             |
| **type**         | **str** |             |
| **contract_uri** | **str** |             |
| **terms_uri**    | **str** |             | [optional] |
| **request_id**   | **str** |             | [optional] |
| **state**        | **str** |             |

## Example

```python
from openapi_client.models.integrations_get_integration_event_delivery200_response import IntegrationsGetIntegrationEventDelivery200Response

# TODO update the JSON string below
json = "{}"
# create an instance of IntegrationsGetIntegrationEventDelivery200Response from a JSON string
integrations_get_integration_event_delivery200_response_instance = IntegrationsGetIntegrationEventDelivery200Response.from_json(json)
# print the JSON string representation of the object
print(IntegrationsGetIntegrationEventDelivery200Response.to_json())

# convert the object into a dict
integrations_get_integration_event_delivery200_response_dict = integrations_get_integration_event_delivery200_response_instance.to_dict()
# create an instance of IntegrationsGetIntegrationEventDelivery200Response from a dict
integrations_get_integration_event_delivery200_response_from_dict = IntegrationsGetIntegrationEventDelivery200Response.from_dict(integrations_get_integration_event_delivery200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
