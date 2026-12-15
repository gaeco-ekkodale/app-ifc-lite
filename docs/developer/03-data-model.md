# Data model

## Storage

PostgreSQL 18 with the tables of the three projection packages and their read positions; EF Core
migrations in `Server/Api/Data/Migrations`, applied at startup. Files are not stored here.

## Element resolution (`Graph/ModelRules.cs`)

- Element → parent edges up to `IfcProject` → `mont:isAbout` backwards → file references.
- Platform building → `BuildingHasIfcBuilding` → IfcBuildings → up to every `IfcProject` (whole models);
  IfcProject or IfcBuilding → the whole model; IfcBuildingStorey → only this storey.
- The GlobalId comes from the property with the local name `GlobalId` (also `global_id`, `globalId`).
  IFClite resolves it across the loaded models itself (`SELECT_BY_GUID`); gaeco keeps no mapping.
- The storey comes from the graph: `/view` names the selected or nearest `IfcBuildingStorey` above,
  `…/storeys/{id}/global-ids` the GlobalIds of all readable nodes below it (at most 3,000).
