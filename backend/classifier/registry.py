"""registry.py — stage 2 classifier instances.

Mirrors processors/registry.py.  server.py imports CLASSIFIERS and feeds
each derived feature SensorBatch through every classifier in turn.
"""
from classifier.fidget_gate import FidgetGateClassifier

CLASSIFIERS = [FidgetGateClassifier()]
