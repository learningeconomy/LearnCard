# IntegrationsSetIntegrationWebhookRequestExpected

## Properties

| Name                           | Type    | Description | Notes      |
| ------------------------------ | ------- | ----------- | ---------- |
| **webhook_url**                | **str** |             |
| **secret_version**             | **int** |             |
| **contract_events_enabled_at** | **str** |             | [optional] |

## Example

```python
from openapi_client.models.integrations_set_integration_webhook_request_expected import IntegrationsSetIntegrationWebhookRequestExpected

# TODO update the JSON string below
json = "{}"
# create an instance of IntegrationsSetIntegrationWebhookRequestExpected from a JSON string
integrations_set_integration_webhook_request_expected_instance = IntegrationsSetIntegrationWebhookRequestExpected.from_json(json)
# print the JSON string representation of the object
print(IntegrationsSetIntegrationWebhookRequestExpected.to_json())

# convert the object into a dict
integrations_set_integration_webhook_request_expected_dict = integrations_set_integration_webhook_request_expected_instance.to_dict()
# create an instance of IntegrationsSetIntegrationWebhookRequestExpected from a dict
integrations_set_integration_webhook_request_expected_from_dict = IntegrationsSetIntegrationWebhookRequestExpected.from_dict(integrations_set_integration_webhook_request_expected_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
