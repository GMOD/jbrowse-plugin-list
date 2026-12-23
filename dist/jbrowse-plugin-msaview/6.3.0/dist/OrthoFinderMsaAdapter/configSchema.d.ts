export default function configSchemaF(): import("@jbrowse/core/configuration/configurationSchema").ConfigurationSchemaType<{
    type: {
        type: "string";
    } & {
        defaultValue: string;
    };
    readonly resultsLocation: {
        type: "fileLocation";
    } & {
        defaultValue: unknown;
    };
}, import("@jbrowse/core/configuration/configurationSchema").ConfigurationSchemaOptions<undefined, undefined, true, import("@jbrowse/core/configuration").ConfigurationSchemaRequirement<Partial<Record<string, string[]>>, string>, any>>;
