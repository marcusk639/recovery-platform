import React from 'react';
import {Text, View} from 'react-native';
import {CardForm, type CardFormView} from '@stripe/stripe-react-native';
import CreateGroupPaymentNotice from './CreateGroupPaymentNotice';
import {styles} from './styles';

type Props = {onCardChange: (card: CardFormView.Details) => void};

/** Step 4: the subscription terms and the card form. */
const PaymentStep: React.FC<Props> = ({onCardChange}) => (
  <View style={styles.stepContainer}>
    <Text style={styles.stepTitle}>Payment Information</Text>
    <CreateGroupPaymentNotice />
    <CardForm
      onFormComplete={onCardChange}
      style={styles.cardForm}
      cardStyle={cardFormStyle}
      testID="create-group-card-form"
    />
  </View>
);

export default PaymentStep;

// Stripe CardForm styling (CardFormView.Styles), not a React Native style.
const cardFormStyle: CardFormView.Styles = {
  backgroundColor: '#F9F9F9',
  borderRadius: 8,
  textColor: '#212121',
};
