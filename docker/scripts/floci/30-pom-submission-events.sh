#!/bin/sh
set -eu

# Same names as the CDP topic, the obligations queue and its dead-letter queue.
# The submit API publishes to the topic. The obligations service consumes the queue.
# Raw message delivery is on. The floci image has sh, not bash.

topic_name="waste_batteries_submit_pom_submission_events"
queue_name="waste_batteries_obligations_pom_submission_evts_queue"
dead_letter_name="${queue_name}-deadletter"

topic_arn="$(aws sns create-topic --name "$topic_name" --query TopicArn --output text)"

dead_letter_url="$(aws sqs create-queue --queue-name "$dead_letter_name" --query QueueUrl --output text)"
dead_letter_arn="$(
    aws sqs get-queue-attributes \
        --queue-url "$dead_letter_url" \
        --attribute-names QueueArn \
        --query "Attributes.QueueArn" \
        --output text
)"

queue_url="$(aws sqs create-queue --queue-name "$queue_name" --query QueueUrl --output text)"
queue_arn="$(
    aws sqs get-queue-attributes \
        --queue-url "$queue_url" \
        --attribute-names QueueArn \
        --query "Attributes.QueueArn" \
        --output text
)"

# CDP keeps a dead-letter queue for 10 days and the source queue for 14.
# Visibility timeout and the max receive count match the queue requested in the portal.
aws sqs set-queue-attributes \
    --queue-url "$dead_letter_url" \
    --attributes "VisibilityTimeout=60,ReceiveMessageWaitTimeSeconds=20,MessageRetentionPeriod=864000"

cat > /tmp/waste-batteries-obligations-queue-attributes.json <<EOF
{
  "VisibilityTimeout": "60",
  "ReceiveMessageWaitTimeSeconds": "20",
  "MessageRetentionPeriod": "1209600",
  "RedrivePolicy": "{\"deadLetterTargetArn\":\"$dead_letter_arn\",\"maxReceiveCount\":\"3\"}",
  "Policy": "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":\"*\",\"Action\":\"sqs:SendMessage\",\"Resource\":\"$queue_arn\",\"Condition\":{\"ArnEquals\":{\"aws:SourceArn\":\"$topic_arn\"}}}]}"
}
EOF

aws sqs set-queue-attributes \
    --queue-url "$queue_url" \
    --attributes file:///tmp/waste-batteries-obligations-queue-attributes.json

existing="$(aws sns list-subscriptions-by-topic --topic-arn "$topic_arn" --query "Subscriptions[?Endpoint=='$queue_arn'].SubscriptionArn | [0]" --output text)"
if [ "$existing" = "None" ] || [ -z "$existing" ]; then
    aws sns subscribe \
        --topic-arn "$topic_arn" \
        --protocol sqs \
        --notification-endpoint "$queue_arn" \
        --attributes RawMessageDelivery=true \
        --query SubscriptionArn \
        --output text
fi

echo "Ready: $queue_name is subscribed to $topic_name ($topic_arn), dead-letter $dead_letter_name"
