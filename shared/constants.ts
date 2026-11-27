export const LAB_NAME = 'Microsoft Decision Lab';
export const LAB_VERSION = '0.1.0';

export const DECISION_MODEL_NAME = 'Microsoft-Decision-1.1';
export const DECISION_API_PATH = '/providers/microsoft/v1/systemone';
export const ENTRA_SCOPE = 'https://cognitiveservices.azure.com/.default';

export const SESSION_TOKEN_HEADER = 'X-Lab-Token';
export const DEFAULT_PORT = 8787;
export const DEFAULT_DEV_PORT = 5173;

export const DEPLOYMENT_TYPES = ['GlobalStandard', 'DataZoneStandard'] as const;
export type DeploymentType = (typeof DEPLOYMENT_TYPES)[number];

export const ROLES = {
  call: 'Cognitive Services User',
  deploy: 'Cognitive Services Contributor',
} as const;

export const LINKS = {
  learnArticle:
    'https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision',
  deployModels:
    'https://learn.microsoft.com/azure/foundry/foundry-models/how-to/deploy-foundry-models',
  deploymentTypes:
    'https://learn.microsoft.com/azure/foundry/foundry-models/concepts/deployment-types',
  configureEntra:
    'https://learn.microsoft.com/azure/foundry/foundry-models/how-to/configure-entra-id',
  quotas: 'https://learn.microsoft.com/azure/foundry/foundry-models/quotas-limits',
  regions:
    'https://learn.microsoft.com/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability',
  builtInRoles: 'https://learn.microsoft.com/azure/role-based-access-control/built-in-roles',
  judgeArticle:
    'https://learn.microsoft.com/azure/foundry/observability/how-to/decision-model-judge',
  foundryPortal: 'https://ai.azure.com',
  modelCatalog: 'https://ai.azure.com/catalog/models/Microsoft-Decision-1.1',
  pricing: 'https://azure.microsoft.com/en-us/pricing/details/ai-foundry-models/microsoft/',
  launchBlog:
    'https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/introducing-microsoft-decision-1-1-build-faster-more-efficient-ai-applications-w/4573877',
  architectureBlog:
    'https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/designing-systems-with-microsoft-decision-1-1-in-microsoft-foundry/4570228',
  officialSample: 'https://github.com/jennifermarsman/GitHubIssueClassifier',
  databricksAiDecide:
    'https://learn.microsoft.com/azure/databricks/sql/language-manual/functions/ai_decide',
} as const;
