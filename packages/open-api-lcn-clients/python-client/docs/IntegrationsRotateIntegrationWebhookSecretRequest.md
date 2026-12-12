# IntegrationsRotateIntegrationWebhookSecretRequest

## Properties

| Name         | Type                                                                                                                          | Description | Notes      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **expected** | [**IntegrationsRotateIntegrationWebhookSecretRequestExpected**](IntegrationsRotateIntegrationWebhookSecretRequestExpected.md) |             | [optional] |

## Example

```python
from openapi_client.models.integrations_rotate_integration_webhook_secret_request import IntegrationsRotateIntegrationWebhookSecretRequest

# TODO update the JSON string below
json = "{}"
# create an instance of IntegrationsRotateIntegrationWebhookSecretRequest from a JSON string
integrations_rotate_integration_webhook_secret_request_instance = IntegrationsRotateIntegrationWebhookSecretRequest.from_json(json)
# print the JSON string representation of the object
print(IntegrationsRotateIntegrationWebhookSecretRequest.to_json())

# convert the object into a dict
integrations_rotate_integration_webhook_secret_request_dict = integrations_rotate_integration_webhook_secret_request_instance.to_dict()
# create an instance of IntegrationsRotateIntegrationWebhookSecretRequest from a dict
integrations_rotate_integration_webhook_secret_request_from_dict = IntegrationsRotateIntegrationWebhookSecretRequest.from_dict(integrations_rotate_integration_webhook_secret_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
