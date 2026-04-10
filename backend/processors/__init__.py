# processors — Python business logic layer.
#
# Each processor is a stateful object that receives a raw SensorBatch and
# returns a (possibly empty) list of derived SensorBatches.  All detection,
# feature extraction, and signal processing lives here — never in the dashboard.
#
# Processors are designed to be lifted verbatim into Spine / modality-validator
# once they are mature enough to leave this exploratory repo.
