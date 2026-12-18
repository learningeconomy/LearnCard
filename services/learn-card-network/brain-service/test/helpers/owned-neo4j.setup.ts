import { Neo4jContainer } from '@testcontainers/neo4j';
import type { TestProject } from 'vitest/node';

export default async function setup({ provide }: TestProject) {
    // Each integration suite owns a fresh database and can safely mutate its contents.
    const container = await new Neo4jContainer('neo4j:5').start();
    provide('neo4j-uri', container.getBoltUri());
    provide('neo4j-password', container.getPassword());
    return () => container.stop();
}
