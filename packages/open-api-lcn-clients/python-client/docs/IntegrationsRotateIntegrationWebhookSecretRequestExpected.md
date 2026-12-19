# IntegrationsRotateIntegrationWebhookSecretRequestExpected

## Properties

| Name                           | Type    | Description | Notes      |
| ------------------------------ | ------- | ----------- | ---------- |
| **webhook_url**                | **str** |             |
| **secret_version**             | **int** |             |
| **contract_events_enabled_at** | **str** |             | [optional] |

## Example

```python
from openapi_client.models.integrations_rotate_integration_webhook_secret_request_expected import IntegrationsRotateIntegrationWebhookSecretRequestExpected

# TODO update the JSON string below
json = "{}"
# create an instance of IntegrationsRotateIntegrationWebhookSecretRequestExpected from a JSON string
integrations_rotate_integration_webhook_secret_request_expected_instance = IntegrationsRotateIntegrationWebhookSecretRequestExpected.from_json(json)
# print the JSON string representation of the object
print(IntegrationsRotateIntegrationWebhookSecretRequestExpected.to_json())

# convert the object into a dict
integrations_rotate_integration_webhook_secret_request_expected_dict = integrations_rotate_integration_webhook_secret_request_expected_instance.to_dict()
# create an instance of IntegrationsRotateIntegrationWebhookSecretRequestExpected from a dict
integrations_rotate_integration_webhook_secret_request_expected_from_dict = IntegrationsRotateIntegrationWebhookSecretRequestExpected.from_dict(integrations_rotate_integration_webhook_secret_request_expected_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
